import { describe, expect, it } from 'vitest'
import { matchSpans } from '../matchSpans'

const classes = (ranges: [number, number][]) =>
  matchSpans(ranges.map(([start, end]) => ({ start, end }))).map((s) => s.className)

describe('matchSpans', () => {
  it('shades every other match in a run of touching ones', () => {
    expect(classes([[0, 1], [1, 2], [2, 3]])).toEqual(['hl-match', 'hl-match hl-alt', 'hl-match'])
  })

  it('starts over after a gap', () => {
    expect(classes([[0, 1], [1, 2], [3, 4], [4, 5]])).toEqual([
      'hl-match',
      'hl-match hl-alt',
      'hl-match',
      'hl-match hl-alt',
    ])
  })

  it('marks an empty match without breaking the run', () => {
    expect(classes([[0, 0], [0, 1], [1, 1], [1, 2]])).toEqual(['hl-empty', 'hl-match', 'hl-empty', 'hl-match hl-alt'])
  })

  it('shades the groups like their match, and skips groups with no text', () => {
    const spans = matchSpans([
      { start: 0, end: 1, groups: [{ start: 0, end: 1 }] },
      { start: 1, end: 3, groups: [null, { start: 2, end: 3 }, { start: 3, end: 3 }] },
    ])
    expect(spans.map((s) => s.className)).toEqual(['hl-match', 'hl-g0', 'hl-match hl-alt', 'hl-g1 hl-alt'])
  })
})
