// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import App from '../App'
import { MAX_NESTING } from '../lib/explain'

afterEach(() => {
  cleanup()
  localStorage.clear()
  vi.useRealTimers()
})

const WORK_KEY = 'regexdebugger.work'
const editor = (label: string) => screen.getByLabelText<HTMLTextAreaElement>(label)

const nested = (depth: number) => '('.repeat(depth) + 'a' + ')'.repeat(depth)

describe('App', () => {
  it('survives a pattern nested too deeply to explain', () => {
    render(<App />)
    const pattern = editor('Regular expression pattern')
    fireEvent.change(pattern, { target: { value: nested(5000) } })
    expect(pattern.value).toHaveLength(10_001)
    expect(screen.getByText(/more than 200 levels deep/)).toBeTruthy()

    fireEvent.click(screen.getByText('Explanation'))
    expect(screen.getByText(/too deeply nested to explain/)).toBeTruthy()

    fireEvent.change(pattern, { target: { value: nested(MAX_NESTING) } })
    expect(screen.queryByText(/levels deep/)).toBeNull()
    expect(document.querySelectorAll('.expl')).toHaveLength(MAX_NESTING + 1)
  })

  it('brings back the work of both flavors after a reload', () => {
    render(<App />)
    fireEvent.change(editor('Regular expression pattern'), { target: { value: 'js+' } })
    fireEvent.change(editor('Test string'), { target: { value: 'js text' } })
    fireEvent.change(screen.getByLabelText('Flavor'), { target: { value: 'yarax' } })
    fireEvent.change(editor('Yara-X regular expression'), { target: { value: 'yara+' } })
    // Leaving right after an edit must not lose it.
    fireEvent(window, new Event('pagehide'))
    cleanup()

    render(<App />)
    expect(editor('Yara-X regular expression').value).toBe('yara+')
    fireEvent.change(screen.getByLabelText('Flavor'), { target: { value: 'javascript' } })
    expect(editor('Regular expression pattern').value).toBe('js+')
    expect(editor('Test string').value).toBe('js text')
  })

  it('has working result tabs in both flavors', () => {
    render(<App />)
    fireEvent.click(screen.getByRole('tab', { name: 'Explanation' }))
    expect(screen.getByRole('tabpanel', { name: 'Explanation' }).querySelector('.expl')).toBeTruthy()

    fireEvent.change(screen.getByLabelText('Flavor'), { target: { value: 'yarax' } })
    fireEvent.click(screen.getByRole('tab', { name: /^Analysis/ }))
    expect(screen.getByRole('tabpanel', { name: /^Analysis/ })).toBeTruthy()
  })

  it('saves shortly after an edit, and only then', () => {
    vi.useFakeTimers()
    render(<App />)
    act(() => vi.advanceTimersByTime(1000))
    fireEvent(window, new Event('pagehide'))
    expect(localStorage.getItem(WORK_KEY)).toBeNull()

    fireEvent.change(editor('Regular expression pattern'), { target: { value: 'edited' } })
    expect(localStorage.getItem(WORK_KEY)).toBeNull()
    act(() => vi.advanceTimersByTime(1000))
    expect(localStorage.getItem(WORK_KEY)).toContain('edited')

    // Closing a tab with nothing unsaved must not overwrite another tab's work.
    localStorage.setItem(WORK_KEY, 'from another tab')
    fireEvent(window, new Event('pagehide'))
    expect(localStorage.getItem(WORK_KEY)).toBe('from another tab')
  })
})
