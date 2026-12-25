// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import App from '../App'
import { MAX_NESTING } from '../lib/explain'

afterEach(cleanup)

const nested = (depth: number) => '('.repeat(depth) + 'a' + ')'.repeat(depth)

describe('App', () => {
  it('survives a pattern nested too deeply to explain', () => {
    render(<App />)
    const editor = screen.getByLabelText<HTMLTextAreaElement>('Regular expression pattern')
    fireEvent.change(editor, { target: { value: nested(5000) } })
    expect(editor.value).toHaveLength(10_001)
    expect(screen.getByText(/more than 200 levels deep/)).toBeTruthy()

    fireEvent.click(screen.getByText('Explanation'))
    expect(screen.getByText(/too deeply nested to explain/)).toBeTruthy()

    fireEvent.change(editor, { target: { value: nested(MAX_NESTING) } })
    expect(screen.queryByText(/levels deep/)).toBeNull()
    expect(document.querySelectorAll('.expl')).toHaveLength(MAX_NESTING + 1)
  })
})
