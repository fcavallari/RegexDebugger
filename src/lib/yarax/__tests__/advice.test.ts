/// <reference types="node" />
import { readFileSync } from 'node:fs'
import { beforeAll, describe, expect, it } from 'vitest'
import * as yarax from '@virustotal/yara-x'
import { analyzePattern, costOf } from '../analyze'
import { diagSuggestions, suggest } from '../advice'
import { DEFAULT_YARA_OPTIONS, runYara, type Diag, type YaraModule, type YaraOptions } from '../engine'

function advise(pattern: string, o: Partial<YaraOptions> = {}, diags: Diag[] = []) {
  const opts = { ...DEFAULT_YARA_OPTIONS, ...o }
  const a = analyzePattern(pattern, opts)
  if (a.kind !== 'ok') throw new Error('not analyzed')
  return suggest(pattern, a.atoms, costOf(a, diags, opts.wide)!, diags)
}

const rules = (pattern: string, o: Partial<YaraOptions> = {}, diags: Diag[] = []) => advise(pattern, o, diags).map((s) => s.rule)

describe('suggest', () => {
  it('flags unbounded repetitions on each side of the atom, once per wording', () => {
    const s = advise('eval\\s*\\(\\s*base64_decode\\s*\\(')
    expect(s.map((x) => x.rule)).toEqual(['unbounded-backward', 'unbounded-forward', 'pikevm'])
    expect(s[0].text).toBe(
      '`\\s*` lets verification scan up to 4,096 bytes backward from each atom hit; bound it, for example `\\s{0,16}`.',
    )
    expect(s[1].span).toEqual({ start: 25, end: 28 })
    expect(s[2].text).toMatch(/^PikeVM is used because of `\\s\*`/)
  })

  it('flags a repetition inside the atom span as forward, since verification re-reads the atom', () => {
    expect(advise('foo\\s*bar').map((x) => x.rule)).toEqual(['unbounded-forward', 'pikevm'])
  })

  it('flags short and common-byte atoms', () => {
    expect(advise('ab')[0]).toMatchObject({ rule: 'short-atom', text: 'The best atom is only `ab` (40/88). Put a distinctive literal of 4 or more bytes next to it.' })
    expect(rules('\\x00\\x00\\x00\\x00')).toContain('common-bytes')
  })

  it('flags atom explosions and weak branches', () => {
    expect(advise('[A-Za-z]{2,}x').find((s) => s.rule === 'atom-explosion')?.text).toBe(
      '`[A-Za-z]{2,}` expands to 2,704 atoms of 2 bytes. Anchor the pattern on a literal instead.',
    )
    expect(rules('abcd|e')).toContain('weak-branch')
  })

  it('explains chaining', () => {
    expect(advise('abcd.{0,300}efgh', { s: true }).find((s) => s.rule === 'chained')?.text).toBe(
      "This pattern is split at the `.{0,300}` gap and the pieces are checked separately; the gap isn't limited to 4,096 bytes.",
    )
  })

  it('has nothing to say about a good pattern', () => {
    expect(advise('foo.{0,10}barz')).toEqual([])
    expect(advise('MaliciousPayloadDomain', { wide: true })).toEqual([])
  })

  it('turns engine diagnostics into fixes, and stops there on errors', () => {
    const e015: Diag = { severity: 'error', code: 'E015', title: 'invalid regular expression', labels: [{ text: 'this is greedy', start: 1, end: 3 }], notes: [] }
    expect(advise('a.*?b.*c', {}, [e015])).toEqual([
      {
        rule: 'engine-diag',
        text: 'E015: invalid regular expression. Use only greedy (`*`, `+`, `{n,m}`) or only lazy (`*?`, `+?`, `{n,m}?`) quantifiers in one regex.',
        span: { start: 1, end: 3 },
      },
    ])
    const slow: Diag = { severity: 'warning', code: 'slow_pattern', title: 'slow pattern', labels: [], notes: [] }
    expect(rules('abcd', {}, [slow])).toEqual(['engine-diag', 'drift'])
  })
})

beforeAll(() => {
  yarax.initSync({ module: readFileSync('node_modules/@virustotal/yara-x/pkg/yara_x_js_bg.wasm') })
})

describe('the bound suggested for an unbounded repetition', () => {
  it.each([
    ['foo.*?bar', '.*?', '.{0,16}?'],
    ['foo.+?bar', '.+?', '.{1,17}?'],
    ['foo.{3,}?bar', '.{3,}?', '.{3,19}?'],
    ['foo\\+*?bar', '\\+*?', '\\+{0,16}?'],
    ['foo.*bar', '.*', '.{0,16}'],
  ])('keeps %s as greedy or lazy as it was', (pattern, rep, bound) => {
    expect(advise(pattern)[0].text).toContain(`\`${rep}\` lets`)
    expect(advise(pattern)[0].text).toContain(`for example \`${bound}\`.`)
    const input = 'foo++++barYbar'
    const run = (p: string) => runYara(yarax as unknown as YaraModule, p, DEFAULT_YARA_OPTIONS, input)
    expect(run(pattern).matches).toHaveLength(1)
    expect(run(pattern.replace(rep, bound))).toEqual(run(pattern))
  })
})

describe('diagSuggestions on the engine\'s own syntax errors', () => {
  const fixes = (p: string) =>
    diagSuggestions(runYara(yarax as unknown as YaraModule, p, DEFAULT_YARA_OPTIONS, '').errors).map((s) => s.text)

  it('blames a trailing backslash, which escapes the closing /', () => {
    expect(fixes('abc\\')).toEqual([
      'E001: syntax error. The last `\\` escapes the `/` that closes the regex. Remove it, or write `\\\\` to match a backslash.',
    ])
  })

  it('blames a leading *, which opens a comment', () => {
    expect(fixes('*abc')).toEqual([
      'E001: syntax error. A `*` at the start repeats nothing, and `/*` opens a comment. Remove it, or write `\\*` to match an asterisk.',
    ])
  })
})
