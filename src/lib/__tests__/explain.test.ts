import { describe, expect, it } from 'vitest'
import { tokenize, flattenTokens, extractGroupLabels, nestingDepth } from '../explain'

describe('tokenize', () => {
  it('tokenizes a simple pattern into literals', () => {
    const t = tokenize('abc')
    expect(t.map((x) => x.text)).toEqual(['a', 'b', 'c'])
    expect(t.every((x) => x.type === 'literal')).toBe(true)
  })

  it('attaches ? to the preceding token', () => {
    const t = tokenize('ab?')
    expect(t).toHaveLength(2)
    expect(t[0]).toMatchObject({ text: 'a' })
    expect(t[0].quantifier).toBeUndefined()
    expect(t[1]).toMatchObject({ text: 'b?', quantifier: '?', start: 1, end: 3 })
  })

  it('attaches {n,m} to the preceding token', () => {
    const t = tokenize('x{3,6}')
    expect(t).toHaveLength(1)
    expect(t[0].text).toBe('x{3,6}')
    expect(t[0].quantifier).toBe('{3,6}')
  })

  it('attaches {n} when more pattern follows', () => {
    const t = tokenize('x{3}y')
    expect(t.map((x) => x.text)).toEqual(['x{3}', 'y'])
    expect(t[0]).toMatchObject({ quantifier: '{3}', start: 0, end: 4 })
    expect(t[1]).toMatchObject({ type: 'literal', start: 4, end: 5 })
  })

  it('folds lazy suffixes into the quantifier', () => {
    expect(tokenize('a??')).toEqual([
      { type: 'literal', text: 'a??', start: 0, end: 3, quantifier: '??' },
    ])
    expect(tokenize('a{2,3}?')).toEqual([
      { type: 'literal', text: 'a{2,3}?', start: 0, end: 7, quantifier: '{2,3}?' },
    ])
    const t = tokenize('a*??')
    expect(t.map((x) => x.text)).toEqual(['a*?', '?'])
    expect(t[1].type).toBe('quantifier')
  })

  it('treats bare { as a literal', () => {
    const t = tokenize('x{not}a}')
    const texts = t.map((x) => x.text)
    expect(texts).toContain('{')
    expect(texts).toContain('}')
  })

  it('tokenizes character classes with ranges and escapes', () => {
    const t = tokenize('[^a-z0-9_-]')
    expect(t).toHaveLength(1)
    expect(t[0]).toMatchObject({ type: 'char-class', text: '[^a-z0-9_-]' })
  })

  it('tokenizes anchors and alternation', () => {
    const t = flattenTokens(tokenize('^a|b$'))
    const types = t.map((x) => x.token.type)
    expect(types).toEqual(['anchor', 'literal', 'alt', 'literal', 'anchor'])
  })

  it('carries modifier-scoped flags into flattened children', () => {
    const t = flattenTokens(tokenize('^(?m-s:^.)$'), 's')
    expect(t.map((x) => [x.token.text, x.flags])).toEqual([
      ['^', 's'],
      ['(?m-s:', 's'],
      ['^', 'm'],
      ['.', 'm'],
      ['$', 's'],
    ])
  })

  it('tokenizes capturing group with children', () => {
    const t = tokenize('(ab)+')
    expect(t).toHaveLength(1)
    expect(t[0].type).toBe('group-start')
    expect(t[0].children).toHaveLength(2)
    expect(t[0].quantifier).toBe('+')
  })

  it('tokenizes non-capturing, lookahead, lookbehind, named groups', () => {
    expect(tokenize('(?:ab)')[0].type).toBe('group-non')
    expect(tokenize('(?=ab)')[0].type).toBe('group-lookahead')
    expect(tokenize('(?<=ab)')[0].type).toBe('group-lookbehind')
    expect(tokenize('(?<name>ab)')[0].type).toBe('group-named')
  })

  it('types negative lookarounds by direction', () => {
    expect(tokenize('(?!ab)')[0]).toMatchObject({ type: 'group-lookahead', text: '(?!' })
    expect(tokenize('(?<!ab)')[0]).toMatchObject({ type: 'group-lookbehind', text: '(?<!' })
  })

  it('keeps absolute offsets in nested group children', () => {
    const t = tokenize('(a(b)?)')
    const outer = t[0]
    expect(outer.children?.[0].start).toBe(1)
    const inner = outer.children?.[1]
    expect(inner?.start).toBe(2)
    expect(inner?.children?.[0].start).toBe(3)
  })

  it('keeps absolute offsets three levels deep', () => {
    const t = tokenize('x((a(b)))')
    const g1 = t[1]
    const g2 = g1.children?.[0]
    const g3 = g2?.children?.[1]
    expect(g1).toMatchObject({ start: 1, end: 9 })
    expect(g2).toMatchObject({ start: 2, end: 8 })
    expect(g2?.children?.[0]).toMatchObject({ text: 'a', start: 3, end: 4 })
    expect(g3).toMatchObject({ start: 4, end: 7 })
    expect(g3?.children?.[0]).toMatchObject({ text: 'b', start: 5, end: 6 })
  })

  it('treats [] and [^] as complete classes', () => {
    expect(tokenize('[]a]').map((x) => x.text)).toEqual(['[]', 'a', ']'])
    expect(tokenize('a[^]*b').map((x) => x.text)).toEqual(['a', '[^]*', 'b'])
    expect(extractGroupLabels(tokenize('([^])(a)'))).toEqual(['Group 1', 'Group 2'])
  })

  it('keeps an escaped ] inside a class', () => {
    expect(tokenize('[\\]a]b').map((x) => x.text)).toEqual(['[\\]a]', 'b'])
  })

  it('tokenizes modifier groups as non-capturing', () => {
    const t = tokenize('(?i:ab)+c')
    expect(t.map((x) => x.text)).toEqual(['(?i:+', 'c'])
    expect(t[0]).toMatchObject({ type: 'group-non', quantifier: '+', start: 0, end: 8 })
    expect(t[0].children?.map((c) => [c.text, c.start])).toEqual([['a', 4], ['b', 5]])
    expect(tokenize('(?i-ms:x)')[0]).toMatchObject({ type: 'group-non', text: '(?i-ms:' })
    expect(tokenize('(?-s:x)')[0]).toMatchObject({ type: 'group-non', text: '(?-s:' })
  })

  it('does not count modifier groups as captures', () => {
    expect(extractGroupLabels(tokenize('(?i:a)(b)'))).toEqual(['Group 1'])
    expect(extractGroupLabels(tokenize('(?i:(a)|(?<n>b))(c)'))).toEqual([
      'Group 1',
      'n',
      'Group 3',
    ])
  })

  it('extracts group labels in order', () => {
    expect(extractGroupLabels(tokenize('(a)(?<name>b)'))).toEqual([
      'Group 1',
      'name',
    ])
    expect(extractGroupLabels(tokenize('(?:a)(?=b)'))).toEqual([])
    expect(extractGroupLabels(tokenize('(?<é>a)(?<名前>b)'))).toEqual(['é', '名前'])
  })

  it('measures nesting without counting escapes, classes or siblings', () => {
    expect(nestingDepth('a')).toBe(0)
    expect(nestingDepth('(a)(b)')).toBe(1)
    expect(nestingDepth('(a(?:b(?=c)))')).toBe(3)
    expect(nestingDepth('\\([(((](a)')).toBe(1)
    expect(nestingDepth('('.repeat(100_000) + ')'.repeat(100_000))).toBe(100_000)
    // A ) with nothing to close must not make up for a later (.
    expect(nestingDepth(')'.repeat(500) + '('.repeat(300) + ')'.repeat(300))).toBe(300)
  })

  // Invalid patterns are tokenized too, and here a [ hides the groups from nestingDepth.
  it.each([
    ['(?<[>', '])', ''],
    ['(?<a>x)\\k<[>', ']', ''],
    ['\\p{[}', ']', 'u'],
  ])('survives deep nesting after %s', (before, after, flags) => {
    const n = 20_000
    expect(() => tokenize(before + '('.repeat(n) + ')'.repeat(n) + after, flags)).not.toThrow()
  })

  it('folds lazy quantifiers after groups', () => {
    const lazyStar = tokenize('(a)*?')
    expect(lazyStar).toHaveLength(1)
    expect(lazyStar[0]).toMatchObject({ quantifier: '*?', start: 0, end: 5 })
    const lazyRange = tokenize('(a){2,3}?')
    expect(lazyRange).toHaveLength(1)
    expect(lazyRange[0]).toMatchObject({ quantifier: '{2,3}?', end: 9 })
  })

  it('leaves a third ? as a standalone quantifier', () => {
    const t = tokenize('a???')
    expect(t.map((x) => x.text)).toEqual(['a??', '?'])
    expect(t[1].type).toBe('quantifier')
  })
})

describe('tokenize: escapes longer than two characters', () => {
  const texts = (p: string, flags = '') => tokenize(p, flags).map((t) => [t.type, t.text])
  // What JavaScript itself makes of the pattern.
  const native = (p: string, text: string) => new RegExp(p).test(text)

  it('keeps \\xHH and \\uHHHH whole, with their quantifier', () => {
    expect(texts('\\x41+\\u0042b')).toEqual([['escape-seq', '\\x41+'], ['escape-seq', '\\u0042'], ['literal', 'b']])
    expect(texts('\\x4g')).toEqual([['literal', '\\x'], ['literal', '4'], ['literal', 'g']])
    expect(texts('\\X41')[0]).toEqual(['literal', '\\X'])
  })

  it('reads \\u{…}, surrogate pairs and \\p{…} only in Unicode mode', () => {
    expect(texts('\\u{1F600}', 'u')).toEqual([['escape-seq', '\\u{1F600}']])
    expect(texts('\\ud83d\\ude00', 'u')).toEqual([['escape-seq', '\\ud83d\\ude00']])
    expect(texts('\\u{10FFFF}', 'u')).toHaveLength(1)
    // Past the last code point: not an escape (the engine rejects the pattern).
    expect(texts('\\u{110000}', 'u')[0][0]).toBe('literal')
    expect(texts('\\ud83d\\ude00')).toHaveLength(2)
    expect(texts('\\p{L}+\\P{Script=Greek}', 'u')).toEqual([['meta-class', '\\p{L}+'], ['meta-class', '\\P{Script=Greek}']])
    // Without u, \u{3} is the letter u three times and \p is the letter p.
    expect(texts('\\u{3}')).toEqual([['literal', '\\u{3}']])
    expect(texts('\\p{L}')[0]).toEqual(['literal', '\\p'])
  })

  it('reads \\k<name> as a backreference when the pattern has a named group', () => {
    expect(texts('(?<y>a)\\k<y>?')[1]).toEqual(['backref', '\\k<y>?'])
    expect(tokenize('(?<y>a)(?:\\k<y>)')[1].children).toEqual([{ type: 'backref', text: '\\k<y>', start: 10, end: 15 }])
    // With no named group, \k is the letter k; an escaped ( or a class opens none.
    for (const p of ['\\k<y>', '\\(?<y>\\k<y>', '[(?<y>]\\k<y>', '(?<=a)\\k<y>']) {
      expect(flattenTokens(tokenize(p)).some((t) => t.token.type === 'backref')).toBe(false)
    }
  })

  it('reads \\N as a backreference only if the pattern has that many groups', () => {
    expect(texts('(a)\\1')[1]).toEqual(['backref', '\\1'])
    expect(texts('\\1(a)')[0]).toEqual(['backref', '\\1'])
    expect(tokenize('(?<y>a)(?:\\1)')[1].children?.[0].type).toBe('backref')
    // An escaped (, a class and a non-capturing group don't count.
    for (const p of ['\\1', '\\(\\1', '[(]\\1', '(?:a)\\1', '(?<=a)\\1']) {
      expect(flattenTokens(tokenize(p)).some((t) => t.token.type === 'backref')).toBe(false)
    }
    // Unicode mode has no octal escapes.
    expect(texts('(a)\\1', 'u')[1]).toEqual(['backref', '\\1'])
  })

  it('reads other \\N as octal, as JavaScript does', () => {
    expect(native('^(a)\\2$', 'a\x02')).toBe(true)
    expect(texts('(a)\\2')[1]).toEqual(['escape-seq', '\\2'])
    expect(native('^\\101\\0$', 'A\0')).toBe(true)
    expect(texts('\\101\\0+')).toEqual([['escape-seq', '\\101'], ['escape-seq', '\\0+']])
    expect(texts('\\0', 'u')).toEqual([['escape-seq', '\\0']])
    // Up to \377, and never an 8 or 9.
    expect(native('^\\400$', ' 0')).toBe(true)
    expect(texts('\\400')).toEqual([['escape-seq', '\\40'], ['literal', '0']])
    expect(native('^(a)\\18$', 'a\x018')).toBe(true)
    expect(texts('(a)\\18').slice(1)).toEqual([['escape-seq', '\\1'], ['literal', '8']])
    expect(native('^\\8$', '8')).toBe(true)
    expect(texts('\\8')).toEqual([['literal', '\\8']])
  })

  it('keeps \\cX whole, and reads \\c before anything else as a backslash', () => {
    expect(native('^\\cA$', '\x01')).toBe(true)
    expect(texts('\\cA+b')).toEqual([['escape-seq', '\\cA+'], ['literal', 'b']])
    expect(native('^\\c1$', '\\c1')).toBe(true)
    expect(texts('\\c1')).toEqual([['literal', '\\'], ['literal', 'c'], ['literal', '1']])
  })

  it('reports a trailing backslash once', () => {
    expect(tokenize('a\\')).toEqual([
      { type: 'literal', text: 'a', start: 0, end: 1 },
      { type: 'literal', text: '\\', start: 1, end: 2 },
    ])
  })
})

describe('tokenize: characters outside the BMP', () => {
  it('keeps an emoji whole', () => {
    expect(tokenize('😀a')).toEqual([
      { type: 'literal', text: '😀', start: 0, end: 2 },
      { type: 'literal', text: 'a', start: 2, end: 3 },
    ])
    expect(tokenize('😀+', 'u')).toEqual([{ type: 'literal', text: '😀+', start: 0, end: 3, quantifier: '+' }])
  })

  it('gives a quantifier only the second half without the u flag, as JavaScript does', () => {
    expect(new RegExp('^😀+$').test('😀😀')).toBe(false)
    for (const q of ['+', '{2}']) {
      expect(tokenize('😀' + q).map((t) => t.text)).toEqual(['\ud83d', '\ude00' + q])
    }
    expect(tokenize('😀{')[0].text).toBe('😀')
  })
})
