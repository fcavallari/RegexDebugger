// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { Highlighter, type Span } from '../Highlighter'

afterEach(cleanup)

const html = (text: string, spans: Span[]) =>
  (render(<Highlighter text={text} spans={spans} />).container.firstChild as HTMLElement).innerHTML

const empty = (at: number): Span => ({ start: at, end: at, className: 'hl-empty' })
const MARK = '<span class="hl-empty"></span>'

describe('Highlighter', () => {
  it('marks empty spans at their position', () => {
    expect(html('a<b', [empty(0), empty(1), empty(3)])).toBe(`${MARK}a${MARK}&lt;b${MARK}`)
  })

  it('gives a mark on an empty last line a line to sit on', () => {
    expect(html('', [empty(0)])).toBe(`${MARK}\n`)
    expect(html('a\n', [empty(2)])).toBe(`a\n${MARK}\n`)
  })

  it('marks an empty span inside a colored one', () => {
    expect(html('ab', [{ start: 0, end: 2, className: 'x' }, empty(1)])).toBe(
      `<span class="x">a</span>${MARK}<span class="x">b</span>`,
    )
  })

  // Without the u flag, JavaScript matches the halves of an emoji separately.
  it('never splits a surrogate pair', () => {
    expect(html('a😀b', [empty(0), empty(1), empty(2), empty(3), empty(4)])).toBe(
      `${MARK}a${MARK}😀${MARK}b${MARK}`,
    )
    const half = (start: number, className: string): Span => ({ start, end: start + 1, className })
    expect(html('a😀b', [half(1, 'x'), half(2, 'y')])).toBe('a<span class="y">😀</span>b')
    expect(html('a😀b', [half(1, 'x')])).toBe('a<span class="x">😀</span>b')
    expect(html('a😀b', [half(2, 'x')])).toBe('a<span class="x">😀</span>b')
  })

  it('does not split a pair where coloring stops in a very long text', () => {
    const a = 'a'.repeat(199_999)
    expect(html(`${a}😀b`, [{ start: 199_998, end: 200_001, className: 'x' }])).toBe(
      `${a.slice(1)}<span class="x">a</span>😀b`,
    )
  })

  it('leaves lone surrogates alone', () => {
    expect(html('\ude00\ud83d', [empty(1)])).toBe(`\ude00${MARK}\ud83d`)
  })

  it('keeps the shortest span, and the later one on a tie', () => {
    expect(
      html('abc', [
        { start: 0, end: 3, className: 'match' },
        { start: 1, end: 2, className: 'x' },
        { start: 1, end: 2, className: 'y' },
      ]),
    ).toBe('<span class="match">a</span><span class="y">b</span><span class="match">c</span>')
  })
})
