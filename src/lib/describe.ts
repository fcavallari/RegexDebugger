import { groupModifiers, groupName, isLazy, isUnicodeMode, longEscape, scopedFlags, type Token } from './explain'

const CONTROL: Record<string, string> = {
  '\\n': 'a line feed',
  '\\r': 'a carriage return',
  '\\t': 'a tab character',
  '\\v': 'a vertical tab',
  '\\f': 'a form feed',
  '\\0': 'a null character',
}

const META: Record<string, string> = {
  '\\d': 'a digit (0-9)',
  '\\D': 'any character that is not a digit',
  '\\w': 'a word character (A-Z a-z 0-9 _)',
  '\\W': 'any non-word character',
  '\\s': 'a whitespace character',
  '\\S': 'any non-whitespace character',
}

const MODIFIER_NAME: Record<string, string> = {
  i: 'case-insensitive (i)',
  m: 'multiline (m)',
  s: 'dot-all (s)',
}

function joinList(parts: string[], conj: 'and' | 'or'): string {
  if (parts.length <= 2) return parts.join(` ${conj} `)
  return parts.slice(0, -1).join(', ') + `, ${conj} ` + parts[parts.length - 1]
}

function modifierPhrase(mod: { on: string; off: string }): string {
  const names = (fs: string) => joinList([...fs].map((f) => MODIFIER_NAME[f]), 'and')
  const parts: string[] = []
  if (mod.on) parts.push(`${names(mod.on)} on`)
  if (mod.off) parts.push(`${names(mod.off)} off`)
  return parts.join(', ')
}

function unesc(s: string): string {
  return s.replace(/\\(.)/g, '$1')
}

function atomText(t: Token): string {
  return t.quantifier ? t.text.slice(0, -t.quantifier.length) : t.text
}

const hex4 = (n: number) => n.toString(16).toUpperCase().padStart(4, '0')

// Half of a surrogate pair can't be shown as text.
const isHalf = (c: string) => /^[\ud800-\udfff]$/.test(c)

function charText(c: string): string {
  return isHalf(c) ? `the UTF-16 code unit 0x${hex4(c.charCodeAt(0))}` : `"${c}"`
}

// The character of a \cX or octal escape.
function legacyChar(esc: string): string | null {
  const octal = /^\\([0-7]{1,3})$/.exec(esc)
  if (octal) return String.fromCharCode(parseInt(octal[1], 8))
  return /^\\c\w$/.test(esc) ? String.fromCharCode(esc.charCodeAt(2) % 32) : null
}

function longEscapeText(esc: string): string | null {
  const legacy = legacyChar(esc)
  const long = longEscape(esc, 0, true)
  if (!legacy && !long) return null
  if (long?.kind === 'property') {
    return `a character ${esc[1] === 'p' ? 'with' : 'without'} the Unicode property ${esc.slice(3, -1)}`
  }
  const c = legacy ?? esc.replace(/\\[xu]\{?([\dA-Fa-f]+)\}?/g, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
  if (isHalf(c)) return `${charText(c)} (${esc})`
  const visible = /^[\p{L}\p{N}\p{P}\p{S}]$/u.test(c)
  return `the character ${visible ? `"${c}"` : `U+${hex4(c.codePointAt(0)!)}`} (${esc})`
}

function classEscape(esc: string): string {
  if (esc === '\\b') return 'a backspace'
  return META[esc] ?? CONTROL[esc] ?? longEscapeText(esc) ?? charText(esc.slice(1))
}

function classAtom(body: string, i: number, unicode: boolean): string {
  const long = longEscape(body, i, unicode, true)
  if (long) return long.text
  // \c before anything else is a backslash, then a c.
  if (body.startsWith('\\c', i)) return '\\'
  const at = body[i] === '\\' && i + 1 < body.length ? i + 1 : i
  return body.slice(i, at) + (unicode ? String.fromCodePoint(body.codePointAt(at)!) : body[at])
}

function rangeEnd(atom: string): string | null {
  if (isHalf(atom)) return `\\u${hex4(atom.charCodeAt(0))}`
  if (atom.length === 1 || atom[0] !== '\\') return atom
  const long = longEscape(atom, 0, true)
  if (META[atom] || long?.kind === 'property') return null
  return long || legacyChar(atom) || CONTROL[atom] || atom === '\\b' ? atom : atom.slice(1)
}

function describeClass(text: string, unicode: boolean): string {
  const neg = text[1] === '^'
  let body = text.slice(neg ? 2 : 1)
  if (body.endsWith(']')) body = body.slice(0, -1)
  const parts: string[] = []
  let i = 0
  while (i < body.length) {
    const lo = classAtom(body, i, unicode)
    const j = i + lo.length
    if (body[j] === '-' && j + 1 < body.length) {
      const hi = classAtom(body, j + 1, unicode)
      const from = rangeEnd(lo)
      const to = rangeEnd(hi)
      if (from !== null && to !== null) {
        parts.push(`"${from}-${to}"`)
        i = j + 1 + hi.length
        continue
      }
    }
    parts.push(lo.length > 1 && lo[0] === '\\' ? classEscape(lo) : charText(lo))
    i = j
  }
  if (parts.length === 0) {
    return neg ? 'any character, including line terminators' : 'an empty character class'
  }
  const list = joinList(parts, 'or')
  return neg ? `any character other than ${list}` : `one of ${list}`
}

function quantSuffix(q?: string): string {
  if (!q) return ''
  let core = q
  let lazy = false
  if (isLazy(core)) {
    core = core.slice(0, -1)
    lazy = true
  }
  let phrase = ''
  if (core === '*') phrase = 'zero or more times'
  else if (core === '+') phrase = 'one or more times'
  else if (core === '?') phrase = 'zero or one times'
  else {
    const m = /^\{(\d+)(?:,(\d*))?\}$/.exec(core)
    if (m) {
      phrase =
        m[2] === undefined
          ? `exactly ${m[1]} times`
          : m[2] === ''
            ? `${m[1]} or more times`
            : `between ${m[1]} and ${m[2]} times`
    }
  }
  return `, ${phrase}${lazy ? ' (lazy)' : ''}`
}

function baseAtom(t: Token, flags: string): string {
  const text = atomText(t)
  switch (t.type) {
    case 'literal':
      return `matches ${charText(unesc(text))}`
    case 'dot':
      return flags.includes('s')
        ? 'any character'
        : 'any character except line terminators'
    case 'meta-class':
      return META[text] ?? longEscapeText(text) ?? `escape sequence ${text}`
    case 'escape-seq':
      return CONTROL[text] ?? longEscapeText(text) ?? `escape sequence ${text}`
    case 'backref':
      return `the text captured by group ${text[1] === 'k' ? `"${text.slice(3, -1)}"` : unesc(text)}`
    case 'char-class':
      return describeClass(text, isUnicodeMode(flags))
    case 'anchor':
      if (text === '^') return flags.includes('m') ? 'the start of a line' : 'the start of the string'
      if (text === '$') return flags.includes('m') ? 'the end of a line' : 'the end of the string'
      if (text === '\\b') return 'a word boundary'
      if (text === '\\B') return 'a non-word boundary'
      return 'an anchor'
    case 'alt':
      return 'an alternation branch (or)'
    case 'quantifier':
      return 'a quantifier'
    default:
      return 'a token'
  }
}

export function describeToken(t: Token, flags = ''): string {
  if (t.type.startsWith('group-')) {
    const childFlags = scopedFlags(flags, t)
    const inner = (t.children ?? []).map((c) => describeToken(c, childFlags)).join(' ')
    const name = groupName(t)
    let label = ''
    if (t.type === 'group-start') {
      label = inner ? `a group capturing: ${inner}` : 'an empty group'
    } else if (t.type === 'group-named') {
      label = inner
        ? `a named capturing group "${name ?? ''}": ${inner}`
        : `an empty named group "${name ?? ''}"`
    } else if (t.type === 'group-non') {
      const mod = groupModifiers(t)
      const kind = mod ? `non-capturing group with ${modifierPhrase(mod)}` : 'non-capturing group'
      label = inner ? `a ${kind}: ${inner}` : `an empty ${kind}`
    } else {
      const ahead = t.type === 'group-lookahead'
      const neg = t.text.startsWith(ahead ? '(?!' : '(?<!')
      const kind = `${neg ? 'negative ' : ''}${ahead ? 'lookahead' : 'lookbehind'}`
      const rel = `${neg ? 'not ' : ''}be ${ahead ? 'followed' : 'preceded'} by`
      label = inner ? `a ${kind}: the input must ${rel} ${inner}` : `an empty ${kind}`
    }
    return label + quantSuffix(t.quantifier)
  }
  return baseAtom(t, flags) + quantSuffix(t.quantifier)
}
