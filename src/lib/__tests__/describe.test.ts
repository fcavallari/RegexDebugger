import { describe, expect, it } from 'vitest'
import { describeToken } from '../describe'
import { tokenize } from '../explain'

const first = (text: string) => describeToken(tokenize(text)[0], '')
const last = (text: string) => {
  const t = tokenize(text)
  return describeToken(t[t.length - 1], '')
}

describe('describeToken', () => {
  it('describes literals', () => {
    expect(first('a')).toBe('matches "a"')
  })

  it('describes escapes and meta classes', () => {
    expect(first('\\d')).toBe('a digit (0-9)')
    expect(first('\\n')).toBe('a line feed')
    expect(first('\\b')).toBe('a word boundary')
  })

  it('describes backreferences', () => {
    expect(last('(a)\\1')).toBe('the text captured by group 1')
  })

  it('describes character classes with negation and ranges', () => {
    expect(first('[abc]')).toBe('one of "a", "b", or "c"')
    expect(first('[^a-z]')).toBe('any character other than "a-z"')
    expect(first('[-a]')).toBe('one of "-" or "a"')
  })

  it('describes anchors by flag context', () => {
    expect(first('^')).toBe('the start of the string')
    expect(describeToken(tokenize('^')[0], 'm')).toBe('the start of a line')
    expect(describeToken(tokenize('$')[0], 'ms')).toBe('the end of a line')
  })

  it('describes quantified atoms', () => {
    expect(last('ab+?')).toBe('matches "b", one or more times (lazy)')
    expect(last('a{3,}')).toBe('matches "a", 3 or more times')
    expect(last('a*')).toBe('matches "a", zero or more times')
  })

  it('describes plain and lazy optional quantifiers', () => {
    expect(last('ab?')).toBe('matches "b", zero or one times')
    expect(last('a??')).toBe('matches "a", zero or one times (lazy)')
    expect(last('a{2,3}?')).toBe('matches "a", between 2 and 3 times (lazy)')
  })

  it('describes quantified non-literal atoms', () => {
    expect(first('\\d+')).toBe('a digit (0-9), one or more times')
    expect(first('[ab]*')).toBe('one of "a" or "b", zero or more times')
    expect(last('(a)\\1?')).toBe('the text captured by group 1, zero or one times')
    expect(first('\\n{2}')).toBe('a line feed, exactly 2 times')
  })

  it('describes groups with children', () => {
    expect(first('(ab)')).toBe('a group capturing: matches "a" matches "b"')
    expect(first('(?:x)')).toBe('a non-capturing group: matches "x"')
    expect(first('(?<name>ab)')).toBe('a named capturing group "name": matches "a" matches "b"')
    expect(first('(?=a)')).toBe('a lookahead: the input must be followed by matches "a"')
    expect(first('(?<=a)')).toBe('a lookbehind: the input must be preceded by matches "a"')
  })

  it('describes modifier groups', () => {
    expect(first('(?i:ab)')).toBe(
      'a non-capturing group with case-insensitive (i) on: matches "a" matches "b"',
    )
    expect(first('(?-i:a)')).toBe(
      'a non-capturing group with case-insensitive (i) off: matches "a"',
    )
    expect(first('(?is-m:a)')).toBe(
      'a non-capturing group with case-insensitive (i) and dot-all (s) on, multiline (m) off: matches "a"',
    )
    expect(first('(?ims:a)')).toBe(
      'a non-capturing group with case-insensitive (i), multiline (m), and dot-all (s) on: matches "a"',
    )
    expect(first('(?i:ab)+')).toBe(
      'a non-capturing group with case-insensitive (i) on: matches "a" matches "b", one or more times',
    )
    expect(first('(?i:)')).toBe('an empty non-capturing group with case-insensitive (i) on')
  })

  it('describes a modifier header with no letters as a plain non-capturing group', () => {
    expect(first('(?-:a)')).toBe('a non-capturing group: matches "a"')
  })

  it('describes atoms inside a modifier group with the flags in scope', () => {
    expect(first('(?s:.)')).toBe('a non-capturing group with dot-all (s) on: any character')
    expect(first('(?m:^)')).toBe('a non-capturing group with multiline (m) on: the start of a line')
    expect(describeToken(tokenize('(?-m:$)')[0], 'm')).toBe(
      'a non-capturing group with multiline (m) off: the end of the string',
    )
    expect(first('(?m:^(?-m:^))')).toBe(
      'a non-capturing group with multiline (m) on: the start of a line ' +
        'a non-capturing group with multiline (m) off: the start of the string',
    )
  })

  it('describes negative lookarounds', () => {
    expect(first('(?!a)')).toBe(
      'a negative lookahead: the input must not be followed by matches "a"',
    )
    expect(first('(?<!\\$)')).toBe(
      'a negative lookbehind: the input must not be preceded by matches "$"',
    )
    expect(first('(?!)')).toBe('an empty negative lookahead')
    expect(first('(?=)')).toBe('an empty lookahead')
  })


  it('describes a negated two-member class', () => {
    expect(first('[^ab]')).toBe('any character other than "a" or "b"')
  })

  it('describes escapes inside character classes', () => {
    expect(first('[\\d.]')).toBe('one of a digit (0-9) or "."')
    expect(first('[\\n\\t]')).toBe('one of a line feed or a tab character')
    expect(first('[^\\d\\s]')).toBe(
      'any character other than a digit (0-9) or a whitespace character',
    )
    expect(first('[\\b\\w-]')).toBe(
      'one of a backspace, a word character (A-Z a-z 0-9 _), or "-"',
    )
    expect(first('[\\]-]')).toBe('one of "]" or "-"')
  })

  it('describes ranges with escaped endpoints', () => {
    expect(first('[!-\\/]')).toBe('one of "!-/"')
    expect(first('[\\]-a]')).toBe('one of "]-a"')
    expect(first('[a-\\d]')).toBe('one of "a", "-", or a digit (0-9)')
    expect(first('[\\d-z]')).toBe('one of a digit (0-9), "-", or "z"')
    expect(first('[\\t-\\r]')).toBe('one of "\\t-\\r"')
  })

  it('describes empty and match-anything classes', () => {
    expect(first('[]')).toBe('an empty character class')
    expect(first('[^]')).toBe('any character, including line terminators')
  })
})

describe('describeToken: escapes longer than two characters', () => {
  const only = (p: string, flags = '') => tokenize(p, flags).map((t) => describeToken(t, flags))

  it('names the character of a code escape', () => {
    expect(only('\\x41')).toEqual(['the character "A" (\\x41)'])
    expect(only('\\u00e9+')).toEqual(['the character "é" (\\u00e9), one or more times'])
    expect(only('\\u{1F600}', 'u')).toEqual(['the character "😀" (\\u{1F600})'])
    expect(only('\\x00')).toEqual(['the character U+0000 (\\x00)'])
    expect(only('\\ud83d')).toEqual(['the UTF-16 code unit 0xD83D (\\ud83d)'])
  })

  it('names the character of an octal or control escape', () => {
    expect(only('\\0')).toEqual(['a null character'])
    expect(only('\\0', 'u')).toEqual(['a null character'])
    expect(only('\\101')).toEqual(['the character "A" (\\101)'])
    expect(only('(a)\\2+')[1]).toBe('the character U+0002 (\\2), one or more times')
    expect(only('\\8')).toEqual(['matches "8"'])
    expect(only('\\cA')).toEqual(['the character U+0001 (\\cA)'])
    expect(only('\\c1')[0]).toBe('matches "\\"')
  })

  it('reads octal and control escapes inside a class', () => {
    expect(new RegExp('^[\\101\\cA\\c1]{3}$').test('A\x01\x11')).toBe(true)
    expect(only('[\\101\\cA]')).toEqual(['one of the character "A" (\\101) or the character U+0001 (\\cA)'])
    // A digit or _ after \c counts only inside a class.
    expect(only('[\\c1]')).toEqual(['one of the character U+0011 (\\c1)'])
    expect(only('[\\1-\\37]')).toEqual(['one of "\\1-\\37"'])
    expect(new RegExp('^[\\c!]{3}$').test('\\c!')).toBe(true)
    expect(only('[\\c!]')).toEqual(['one of "\\", "c", or "!"'])
  })

  it('keeps group names outside ASCII', () => {
    expect(only('(?<é>a)')).toEqual(['a named capturing group "é": matches "a"'])
  })

  it('describes Unicode properties and named backreferences', () => {
    expect(only('\\p{L}\\P{Lu}', 'u')).toEqual([
      'a character with the Unicode property L',
      'a character without the Unicode property Lu',
    ])
    expect(only('(?<y>a)\\k<y>')[1]).toBe('the text captured by group "y"')
  })

  it('reads the same escapes inside a class', () => {
    expect(only('[\\x41b]')).toEqual(['one of the character "A" (\\x41) or "b"'])
    expect(only('[\\x41-\\x5A]')).toEqual(['one of "\\x41-\\x5A"'])
    expect(only('[\\p{L}_]', 'u')).toEqual(['one of a character with the Unicode property L or "_"'])
    expect(only('[\\p{L}-z]', 'u')).toEqual(['one of a character with the Unicode property L, "-", or "z"'])
    expect(only('[😀a]', 'u')).toEqual(['one of "😀" or "a"'])
    expect(only('[😀-😂]', 'u')).toEqual(['one of "😀-😂"'])
  })

  it('names half an emoji by its code unit', () => {
    expect(only('😀+')).toEqual([
      'matches the UTF-16 code unit 0xD83D',
      'matches the UTF-16 code unit 0xDE00, one or more times',
    ])
    expect(only('[😀]')).toEqual(['one of the UTF-16 code unit 0xD83D or the UTF-16 code unit 0xDE00'])
  })
})
