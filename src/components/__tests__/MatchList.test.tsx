// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { MatchList } from '../MatchList'
import { runRegex } from '../../lib/matcher'

afterEach(cleanup)

const groupCells = (pattern: string, input: string) => {
  const { container } = render(
    <MatchList matches={runRegex(pattern, 'g', input, 1)} groupLabels={[{ label: 'Group 1', index: 1 }]} />,
  )
  return [...container.querySelectorAll('td .gvalue')].map((d) => [d.textContent, d.getAttribute('title')])
}

describe('MatchList', () => {
  it('shows a dash for a group that did not take part in the match', () => {
    expect(groupCells('a(b)?', 'ab a')).toEqual([['b', 'b'], ['—', '(no match)']])
  })

  it('leaves the cell of a group that matched the empty string empty', () => {
    expect(groupCells('a(b*)', 'a')).toEqual([['', '']])
  })
})
