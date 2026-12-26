// @vitest-environment jsdom
import { useState } from 'react'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { Results } from '../Results'

afterEach(cleanup)

function Example() {
  const [tab, setTab] = useState<'one' | 'two' | 'three'>('one')
  return (
    <Results
      tabs={[
        { id: 'one', label: 'One', badge: '7' },
        { id: 'two', label: 'Two' },
        { id: 'three', label: 'Three' },
      ]}
      tab={tab}
      onTab={setTab}
    >
      content of {tab}
    </Results>
  )
}

const tab = (name: string) => screen.getByRole('tab', { name })
const selected = () => screen.getByRole('tab', { selected: true })

describe('Results', () => {
  it('names the panel after the selected tab and links the two', () => {
    render(<Example />)
    expect(screen.getByRole('tablist', { name: 'Results' })).toBeTruthy()
    expect(selected()).toBe(tab('One 7'))
    const panel = screen.getByRole('tabpanel', { name: 'One 7' })
    expect(selected().getAttribute('aria-controls')).toBe(panel.id)

    fireEvent.click(tab('Two'))
    expect(selected()).toBe(tab('Two'))
    expect(screen.getByRole('tabpanel', { name: 'Two' }).textContent).toBe('content of two')
  })

  it('moves and focuses with the arrow keys, Home and End', () => {
    render(<Example />)
    tab('One 7').focus()
    for (const [key, name] of [
      ['ArrowRight', 'Two'],
      ['End', 'Three'],
      ['ArrowRight', 'One 7'],
      ['ArrowLeft', 'Three'],
      ['Home', 'One 7'],
    ]) {
      fireEvent.keyDown(document.activeElement!, { key })
      expect(selected()).toBe(tab(name))
      expect(document.activeElement).toBe(tab(name))
    }
  })

  it('leaves other keys and browser shortcuts alone', () => {
    render(<Example />)
    // fireEvent returns false when the default action was prevented.
    expect(fireEvent.keyDown(tab('One 7'), { key: 'a' })).toBe(true)
    expect(fireEvent.keyDown(tab('One 7'), { key: 'ArrowRight', altKey: true })).toBe(true)
    expect(selected()).toBe(tab('One 7'))
  })

  it('puts only the selected tab in the Tab order, then the panel', () => {
    render(<Example />)
    fireEvent.click(tab('Two'))
    expect(screen.getAllByRole('tab').map((t) => t.tabIndex)).toEqual([-1, 0, -1])
    expect(screen.getByRole('tabpanel').tabIndex).toBe(0)
  })
})
