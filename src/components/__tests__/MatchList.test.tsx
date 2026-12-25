// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { MatchList } from '../MatchList'
import { MAX_MATCHES, runRegex } from '../../lib/matcher'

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

  it('names an empty match', () => {
    const { container } = render(<MatchList matches={runRegex('^', 'g', 'a', 0)} groupLabels={[]} />)
    expect(container.querySelector('.mtext')?.textContent).toBe('(empty)')
  })

  it('draws a long list in steps, starting over for new matches', () => {
    const list = (n: number) => <MatchList matches={runRegex('a', 'g', 'a'.repeat(n), 0)} groupLabels={[]} />
    const { container, rerender } = render(list(1200))
    const rows = () => container.querySelectorAll('tbody tr').length
    expect(rows()).toBe(500)
    expect(screen.getByText(/Showing 500 of 1,200 matches/)).toBeTruthy()
    fireEvent.click(screen.getByText('Show more'))
    expect(rows()).toBe(1000)
    fireEvent.click(screen.getByText('Show more'))
    expect(rows()).toBe(1200)
    expect(screen.queryByText('Show more')).toBeNull()

    rerender(list(1100))
    expect(rows()).toBe(500)
    rerender(list(500))
    expect(screen.queryByText(/Showing/)).toBeNull()
  })

  it('says when matching stopped at the limit', () => {
    render(<MatchList matches={runRegex('a', 'g', 'a'.repeat(MAX_MATCHES + 1), 0)} groupLabels={[]} />)
    expect(screen.getByText(/Matching stops at 10,000 matches, so there may be more/)).toBeTruthy()
  })
})
