// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { TokenReference } from '../TokenReference'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

it('renders a table React accepts as valid HTML', () => {
  const error = vi.spyOn(console, 'error').mockImplementation(() => {})
  const { container } = render(<TokenReference flavor="javascript" />)
  expect(container.querySelectorAll('tbody > tr').length).toBeGreaterThan(0)
  expect(error).not.toHaveBeenCalled()
})
