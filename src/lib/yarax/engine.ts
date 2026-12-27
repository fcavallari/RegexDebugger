import { MAX_MATCHES } from '../matcher'

export interface YaraOptions {
  i: boolean
  s: boolean
  nocase: boolean
  wide: boolean
  ascii: boolean
  fullword: boolean
}

export const DEFAULT_YARA_OPTIONS: YaraOptions = {
  i: false,
  s: false,
  nocase: false,
  wide: false,
  ascii: false,
  fullword: false,
}

export interface DiagLabel {
  text: string
  start: number | null
  end: number | null
}

export interface Diag {
  severity: 'error' | 'warning'
  code: string
  title: string
  labels: DiagLabel[]
  notes: string[]
}

export interface YaraMatch {
  offset: number
  length: number
}

export interface EngineResult {
  matches: YaraMatch[]
  errors: Diag[]
  warnings: Diag[]
}

interface ScanPattern {
  matches: YaraMatch[]
}

interface ScanResult {
  matches: { patterns: ScanPattern[] }[]
}

export interface YaraModule {
  Compiler: new () => {
    addSource(source: string): void
    build(): { scanner(): YaraScanner; free(): void }
    readonly warnings: string[]
    free(): void
  }
}

interface YaraScanner {
  setMaxMatchesPerPattern(n: number): void
  scan(payload: Uint8Array): ScanResult
  free(): void
}

export const RULE_PREFIX = 'rule t { strings: $a = /'
const GUTTER = 4

export function buildRuleSource(pattern: string, opts: YaraOptions): string {
  const suffix = (opts.i ? 'i' : '') + (opts.s ? 's' : '')
  const mods = (['nocase', 'wide', 'ascii', 'fullword'] as const)
    .filter((m) => opts[m])
    .map((m) => ' ' + m)
    .join('')
  return `${RULE_PREFIX}${pattern}/${suffix}${mods} condition: $a }`
}

const WIDE =
  /[\u1100-\u115F\u2E80-\u303E\u3041-\u33FF\u3400-\u4DBF\u4E00-\u9FFF\uA000-\uA4CF\uAC00-\uD7A3\uF900-\uFAFF\uFE30-\uFE4F\uFF00-\uFF60\uFFE0-\uFFE6\u{20000}-\u{3FFFD}]|(?!\p{Regional_Indicator})\p{Emoji_Presentation}/u
const ZERO_WIDTH = /[\p{Mn}\p{Me}\p{Cf}]/u

function charWidth(ch: string): number {
  if (ZERO_WIDTH.test(ch)) return 0
  return WIDE.test(ch) ? 2 : 1
}

function columnIndex(line: string, col: number): number {
  let width = 0
  let index = 0
  for (const ch of line) {
    const w = charWidth(ch)
    if (width >= col && w > 0) break
    width += w
    index += ch.length
  }
  return index
}

const CUT = '...'
// A run of markers, which may be cut in the middle, and the label after it. The
// label ends where another run follows on the same line.
const RUN = /([\^-]+(?:\.{3}[\^-]+)?)(?: +(?![ ^-])((?:(?! +(?:\^+|--+)(?: |$)).)+))?/g

interface Run {
  col: number
  len: number
  text: string | null
}

// Maps display columns of the source line the engine shows to indices in
// `source`, the whole rule. The engine shortens long lines with `...` at either
// end, so columns count from the first run, whose place the header gives. It
// also cuts the middle out of a long run; what follows is found by its text.
// Over wide characters it cuts only the markers, and the place can't be told.
function sourceIndex(
  line: string,
  source: string,
  runs: Run[],
  marks: string,
  header: number,
): (col: number) => number | null {
  const firstAt = [...source].slice(0, header - 1).join('').length
  const cutRun = runs.find((r) => marks.slice(r.col, r.col + r.len).includes(CUT))
  const cut = cutRun ? marks.indexOf(CUT, cutRun.col) : Infinity
  return (col) => {
    if (col <= cut) return firstAt + columnIndex(source.slice(firstAt), col - runs[0].col)
    const cutAt = columnIndex(line, cut)
    if (!line.startsWith(CUT, cutAt)) return null
    const after = cutAt + CUT.length
    const rest = line.slice(after).replace(/\.{3}$/, '')
    const at = source.indexOf(rest)
    return at >= 0 && at === source.lastIndexOf(rest) ? at + columnIndex(line, col) - after : null
  }
}

function patternRange(start: number | null, end: number | null, patternLen: number): [number, number] | null {
  if (start === null || end === null) return null
  const from = Math.max(start - RULE_PREFIX.length, 0)
  const to = Math.min(end - RULE_PREFIX.length, patternLen)
  return from < to ? [from, to] : null
}

// `pattern` and `opts` are what the engine was given; see buildRuleSource.
export function parseDiag(text: string, pattern: string, opts: YaraOptions): Diag {
  const lines = text.split('\n')
  const head = /^(error|warning)\[([^\]]+)\]: (.*)$/.exec(lines[0])
  const diag: Diag = {
    severity: head?.[1] === 'warning' ? 'warning' : 'error',
    code: head?.[2] ?? '',
    title: head?.[3] ?? lines[0],
    labels: [],
    notes: [],
  }
  const src = lines.findIndex((l) => /^\d+ \| /.test(l))
  const runs: Run[] = []
  const marks = src >= 0 ? (lines[src + 1] ?? '').slice(GUTTER) : ''
  if (marks) {
    for (const m of marks.matchAll(RUN)) {
      runs.push({ col: m.index, len: m[1].length, text: m[2] ?? null })
    }
    for (const line of lines.slice(src + 2)) {
      if (!line.startsWith('  |')) continue
      const body = line.slice(GUTTER)
      const col = body.search(/\S/)
      if (col < 0 || body[col] === '|') continue
      const text = body.slice(col).trim()
      const open = runs.find((r) => r.col === col && r.text === null)
      const taken = runs.findIndex((r) => r.col === col)
      if (open) open.text = text
      else if (taken >= 0) runs.splice(taken + 1, 0, { ...runs[taken], text })
    }
  }
  const header = /^\s*--> line:\d+:(\d+)$/m.exec(text)
  const indexOf =
    runs.length && header
      ? sourceIndex(lines[src].slice(GUTTER), buildRuleSource(pattern, opts), runs, marks, Number(header[1]))
      : () => null
  for (const r of runs) {
    const range = patternRange(indexOf(r.col), indexOf(r.col + r.len), pattern.length)
    diag.labels.push({ text: r.text ?? '', start: range?.[0] ?? null, end: range?.[1] ?? null })
  }
  for (const line of lines) {
    const note = /^\s*= (?:note|help): (.*)$/.exec(line)
    if (note) diag.notes.push(note[1])
  }
  return diag
}

const LOCAL_CODES = new Set(['input', 'crash'])

export function formatDiag(d: Diag): string {
  const head = LOCAL_CODES.has(d.code) ? d.title : `${d.code}: ${d.title}`
  const labels = d.labels.map((l) => l.text).filter(Boolean)
  const line = labels.length ? `${head} — ${labels.join('; ')}` : head
  return [line, ...d.notes.map((n) => `note: ${n}`)].join('\n')
}

export function hasUnescapedSlash(pattern: string): boolean {
  for (let i = 0; i < pattern.length; i++) {
    if (pattern[i] === '\\') i++
    else if (pattern[i] === '/') return true
  }
  return false
}

// Escapes exactly the slashes hasUnescapedSlash finds, classes included.
export function escapeSlashes(pattern: string): string {
  let out = ''
  for (let i = 0; i < pattern.length; i++) {
    if (pattern[i] === '\\') {
      out += pattern.slice(i, i + 2)
      i++
    } else out += pattern[i] === '/' ? '\\/' : pattern[i]
  }
  return out
}

const SLASH_NOTE = 'Yara-X ends the regex at an unescaped `/`; write it as `\\/`'

function crashed(e: unknown): EngineResult {
  const text = e instanceof Error ? e.message : String(e)
  return localError(
    'crash',
    `the Yara-X engine crashed on this pattern (${text}). ` +
      'Each crash leaks engine memory; reload the page if valid patterns start failing',
  )
}

function localError(code: string, title: string): EngineResult {
  return {
    matches: [],
    errors: [{ severity: 'error', code, title, labels: [], notes: [] }],
    warnings: [],
  }
}

export function runYara(
  mod: YaraModule,
  pattern: string,
  opts: YaraOptions,
  input: string,
  onCompiled?: (warnings: Diag[]) => void,
): EngineResult {
  if (!pattern) return { matches: [], errors: [], warnings: [] }
  if (/[\r\n]/.test(pattern)) {
    return localError('input', 'a Yara-X regex must be on a single line')
  }
  if (hasUnescapedSlash(pattern)) return localError('input', SLASH_NOTE)
  const compiler = new mod.Compiler()
  try {
    compiler.addSource(buildRuleSource(pattern, opts))
  } catch (e) {
    const text = e instanceof Error ? e.message : String(e)
    if (!/^error\[/.test(text)) return crashed(e)
    compiler.free()
    return { matches: [], errors: [parseDiag(text, pattern, opts)], warnings: [] }
  }
  const owned: { free(): void }[] = [compiler]
  try {
    const warnings = compiler.warnings.map((w) => parseDiag(w, pattern, opts))
    const rules = compiler.build()
    owned.push(rules)
    const scanner = rules.scanner()
    owned.push(scanner)
    scanner.setMaxMatchesPerPattern(MAX_MATCHES)
    onCompiled?.(warnings)
    const result = scanner.scan(new TextEncoder().encode(input))
    const matches = result.matches
      .flatMap((r) => r.patterns)
      .flatMap((p) => p.matches)
      .map(({ offset, length }) => ({ offset, length }))
      .sort((a, b) => a.offset - b.offset || a.length - b.length)
    return { matches, errors: [], warnings }
  } catch (e) {
    return crashed(e)
  } finally {
    for (const o of owned.reverse()) {
      try {
        o.free()
      } catch {
        // an object the crash left unusable can't be freed; skip it
      }
    }
  }
}
